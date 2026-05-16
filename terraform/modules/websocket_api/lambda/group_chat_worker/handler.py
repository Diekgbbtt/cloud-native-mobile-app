"""
Worker Lambda: Group Chat Message Broadcaster

Consumes messages from SQS (published by EventBridge from chat.service)
and broadcasts them to all WebSocket connections in the group.

Flow:
1. SQS event contains: chat_id, message_id, sender_id, encrypted_payload, sender_key_map
2. Query Connections table for all connection IDs in this chat
3. For each connection, send message via API Gateway Management API
4. If a user has no active connection, message stays in DynamoDB for polling
"""

import json
import os
import logging
from typing import Any

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

# AWS Clients
dynamodb = boto3.resource("dynamodb", region_name=os.getenv("AWS_REGION", "eu-west-3"))
apigw_management = boto3.client("apigatewaymanagementapi")

# Environment variables
CONNECTIONS_TABLE = os.getenv("CONNECTIONS_TABLE", "Connections")
CHATS_TABLE = os.getenv("CHATS_TABLE", "Chats")
WEBSOCKET_API_ENDPOINT = os.getenv("WEBSOCKET_API_ENDPOINT", "")

# DynamoDB Tables
connections_table = dynamodb.Table(CONNECTIONS_TABLE)
chats_table = dynamodb.Table(CHATS_TABLE)


def lambda_handler(event: dict, context: Any) -> dict:
    """
    Handler for SQS events containing GroupChatMessage events.
    
    Args:
        event: SQS event with Records containing GroupChatMessage payloads
        context: Lambda context
    
    Returns:
        SQS batch response with successful and failed message IDs
    """
    logger.info(f"Received {len(event.get('Records', []))} SQS records")
    
    batch_result = {
        "batchItemFailures": []
    }
    
    for record in event.get("Records", []):
        try:
            # Parse SQS message body
            message_body = json.loads(record["body"])
            detail = message_body.get("detail", {})
            
            chat_id = detail.get("chat_id")
            message_id = detail.get("message_id")
            sender_id = detail.get("sender_id")
            encrypted_payload = detail.get("encrypted_payload", "")
            sender_key_map = detail.get("sender_key_map", {})
            
            logger.info(f"Processing message {message_id} in chat {chat_id} from {sender_id}")
            
            # Broadcast to all active WebSocket connections in this chat
            broadcast_to_group_chat(
                chat_id,
                message_id,
                sender_id,
                encrypted_payload,
                sender_key_map
            )
            
        except Exception as e:
            logger.exception(f"Failed to process record: {e}")
            batch_result["batchItemFailures"].append({
                "itemId": record.get("messageId", "")
            })
    
    return batch_result


def broadcast_to_group_chat(
    chat_id: str,
    message_id: str,
    sender_id: str,
    encrypted_payload: str,
    sender_key_map: dict
) -> None:
    """
    Broadcast group message to all active WebSocket connections.
    
    Process:
    1. Query Connections table for all active connections in this chat
    2. For each connection, send via API Gateway Management API
    3. If send fails (e.g., stale connection), log and continue
    
    Offline fallback: Message already stored in DynamoDB, will be fetched via polling.
    """
    try:
        # Query for all connections in this chat
        # Connections are stored as: PK="CONNECTION#{connection_id}", SK="USER#{user_id}"
        resp = connections_table.query(
            IndexName="ChatIdIndex",  # Assuming index on chat_id
            KeyConditionExpression="chat_id = :chat_id",
            ExpressionAttributeValues={":chat_id": chat_id}
        )
        
        connections = resp.get("Items", [])
        logger.info(f"Found {len(connections)} active connections in chat {chat_id}")
        
        # Message to send
        message = {
            "action": "message",
            "chat_id": chat_id,
            "message_id": message_id,
            "sender_id": sender_id,
            "encrypted_payload": encrypted_payload,
            "sender_key_map": sender_key_map,
            "type": "GroupChatMessage"
        }
        
        message_json = json.dumps(message)
        failed_connections = []
        
        for conn in connections:
            connection_id = conn.get("connection_id")
            user_id = conn.get("user_id")
            
            if not connection_id:
                logger.warning(f"Connection missing connection_id: {conn}")
                continue
            
            try:
                # Send message via API Gateway Management API
                apigw_management.post_to_connection(
                    ConnectionId=connection_id,
                    Data=message_json.encode("utf-8")
                )
                logger.info(f"Sent message to connection {connection_id} (user {user_id})")
                
            except apigw_management.exceptions.GoneException:
                # Connection is gone, mark for cleanup
                logger.info(f"Connection {connection_id} is stale, marking for deletion")
                failed_connections.append(connection_id)
                
            except Exception as e:
                logger.exception(f"Failed to send to connection {connection_id}: {e}")
                failed_connections.append(connection_id)
        
        # Clean up stale connections
        if failed_connections:
            logger.info(f"Cleaning up {len(failed_connections)} stale connections")
            cleanup_stale_connections(failed_connections)
            
    except Exception as e:
        logger.exception(f"Failed to broadcast message to group chat {chat_id}: {e}")


def cleanup_stale_connections(connection_ids: list[str]) -> None:
    """
    Delete stale connection entries from DynamoDB.
    
    These are connections that no longer exist (client disconnected).
    """
    for connection_id in connection_ids:
        try:
            connections_table.delete_item(
                Key={"PK": f"CONNECTION#{connection_id}"}
            )
            logger.info(f"Deleted stale connection {connection_id}")
        except Exception as e:
            logger.exception(f"Failed to delete connection {connection_id}: {e}")
